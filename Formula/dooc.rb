class Dooc < Formula
  desc "Compile, preview, and edit documentation"
  homepage "https://github.com/dooc-dev/dooc"
  version "0.0.42"
  version_scheme 1

  on_macos do
    on_arm do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.42/dooc-darwin-arm64.tar.gz"
      sha256 "546da43851fe8e46bed65574203d422d84514d1f8b48408d862c4a4b1e51d874"
    end
    on_intel do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.42/dooc-darwin-x64.tar.gz"
      sha256 "95e6112131f7d854a3ce98cf002ac154ba935b82e082e537b11a5ee64decb923"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.42/dooc-linux-arm64.tar.gz"
      sha256 "a002534f148a2242b72586a802e7861b51a691dd3346177e0b2d3c406c56e00f"
    end
    on_intel do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.42/dooc-linux-x64.tar.gz"
      sha256 "61ce2be9b43a2fb0123d88f485779001e89c9438e23b05ca9d0cd3e8030f2d76"
    end
  end

  def install
    bin.install "dooc"
  end

  test do
    assert_match "usage: dooc", shell_output("#{bin}/dooc --help")
  end
end
