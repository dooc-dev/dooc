class Dooc < Formula
  desc "Compile, preview, and edit documentation"
  homepage "https://github.com/dooc-dev/dooc"
  version "0.0.26"
  version_scheme 1

  on_macos do
    on_arm do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.26/dooc-darwin-arm64.tar.gz"
      sha256 "3cada4e1f85bf9972f20436d6dd1e941bc5a439f1fe0349f9b6bdccdc9fbe143"
    end
    on_intel do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.26/dooc-darwin-x64.tar.gz"
      sha256 "128b8019485ca4f353ee18adfd97eae353b1446322ebf33c4a7e06be4df7e4f1"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.26/dooc-linux-arm64.tar.gz"
      sha256 "26bb9919b0922edcdc3f704ba11bfa2362b14e77858f6523f1c6b2ad1e0b43fe"
    end
    on_intel do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.26/dooc-linux-x64.tar.gz"
      sha256 "74c612bd8c7041fa775afa82870e7127286d4c87a96f0bb55e4720ffa9b643af"
    end
  end

  def install
    bin.install "dooc"
  end

  test do
    assert_match "usage: dooc", shell_output("#{bin}/dooc --help")
  end
end
