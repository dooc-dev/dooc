class Dooc < Formula
  desc "Compile, preview, and edit documentation"
  homepage "https://github.com/dooc-dev/dooc"
  version "0.0.30"
  version_scheme 1

  on_macos do
    on_arm do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.30/dooc-darwin-arm64.tar.gz"
      sha256 "b650aa33e7d155e7b76bbbdcd553d80b881fc2efe477399c52587b636163c9ff"
    end
    on_intel do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.30/dooc-darwin-x64.tar.gz"
      sha256 "599fc3f4ba84e9bd8dcade308e583c171fb5c0a4d6133f442e4ee566e73d200a"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.30/dooc-linux-arm64.tar.gz"
      sha256 "b9dccb44715551742e3c8e6636cad33b9b7be123696ac32134352cf2d6d222e8"
    end
    on_intel do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.30/dooc-linux-x64.tar.gz"
      sha256 "b1453147ccea5f5c04aee19ab0bac48923180535204ee744c526f941ac20572b"
    end
  end

  def install
    bin.install "dooc"
  end

  test do
    assert_match "usage: dooc", shell_output("#{bin}/dooc --help")
  end
end
